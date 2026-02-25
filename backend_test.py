#!/usr/bin/env python3
"""
Comprehensive Backend API Tests for Employee Voucher & Early Salary System
Tests all endpoints with various scenarios and validations.
"""

import requests
import json
from datetime import datetime, timedelta
import time

# Backend URL from frontend environment configuration
BASE_URL = "https://app-preview-mobile-1.preview.emergentagent.com/api"

class BackendTester:
    def __init__(self):
        self.session = requests.Session()
        self.test_results = []
        self.request_ids = []  # Store created request IDs for cleanup
    
    def log_result(self, test_name, success, message, response_data=None):
        """Log test results"""
        status = "✅ PASS" if success else "❌ FAIL"
        print(f"{status}: {test_name}")
        if message:
            print(f"   {message}")
        if not success and response_data:
            print(f"   Response: {response_data}")
        print()
        
        self.test_results.append({
            'test': test_name,
            'success': success,
            'message': message,
            'response': response_data
        })
    
    def make_request(self, method, endpoint, **kwargs):
        """Make HTTP request with error handling"""
        url = f"{BASE_URL}{endpoint}"
        try:
            response = self.session.request(method, url, timeout=30, **kwargs)
            return response
        except requests.exceptions.RequestException as e:
            return None, str(e)
    
    def test_1_demo_data_initialization(self):
        """Test demo data initialization"""
        print("🧪 Testing Demo Data Initialization...")
        
        response = self.make_request('POST', '/init-demo-data')
        
        if response is None:
            self.log_result("Demo Data Init", False, "Connection failed")
            return False
        
        if response.status_code == 200:
            data = response.json()
            if data.get('message') == 'Demo data initialized successfully':
                self.log_result("Demo Data Init", True, "Demo data initialized successfully")
                return True
            else:
                self.log_result("Demo Data Init", False, f"Unexpected response: {data}")
                return False
        else:
            self.log_result("Demo Data Init", False, f"Status {response.status_code}: {response.text}")
            return False
    
    def test_2_employee_endpoints(self):
        """Test employee data retrieval"""
        print("🧪 Testing Employee Endpoints...")
        
        # Test valid employee
        response = self.make_request('GET', '/employee/emp_001')
        
        if response is None:
            self.log_result("Get Employee", False, "Connection failed")
            return False
        
        if response.status_code == 200:
            employee = response.json()
            
            # Verify required fields
            required_fields = ['id', 'name', 'email', 'monthly_salary', 'joining_date', 'bank_account', 'bank_name', 'ifsc_code']
            missing_fields = [field for field in required_fields if field not in employee]
            
            if missing_fields:
                self.log_result("Get Employee", False, f"Missing fields: {missing_fields}")
                return False
            
            # Verify specific values
            if employee['id'] != 'emp_001':
                self.log_result("Get Employee", False, f"Wrong employee ID: {employee['id']}")
                return False
            
            if employee['monthly_salary'] != 80000:
                self.log_result("Get Employee", False, f"Wrong salary: {employee['monthly_salary']}, expected 80000")
                return False
            
            if employee['joining_date'] != '2023-01-15':
                self.log_result("Get Employee", False, f"Wrong joining date: {employee['joining_date']}")
                return False
            
            self.log_result("Get Employee", True, f"Employee data correct: {employee['name']}, Salary: ₹{employee['monthly_salary']}")
            return True
        else:
            self.log_result("Get Employee", False, f"Status {response.status_code}: {response.text}")
            return False
    
    def test_3_early_salary_eligibility(self):
        """Test early salary eligibility checks"""
        print("🧪 Testing Early Salary Eligibility...")
        
        # Test eligible employee (emp_001 joined 2023-01-15, should be eligible)
        response = self.make_request('GET', '/early-salary/eligibility/emp_001')
        
        if response is None:
            self.log_result("Eligibility Check", False, "Connection failed")
            return False
        
        if response.status_code == 200:
            eligibility = response.json()
            
            if not eligibility.get('eligible'):
                # If not eligible, check if it's because of monthly limit
                if 'Already requested early salary this month' in eligibility.get('reason', ''):
                    self.log_result("Eligibility Check", True, f"Not eligible due to monthly limit: {eligibility['reason']}")
                else:
                    self.log_result("Eligibility Check", False, f"Should be eligible but got: {eligibility}")
                    return False
            else:
                # Should be eligible
                if eligibility['max_advance_amount'] != 40000:  # 50% of 80000
                    self.log_result("Eligibility Check", False, f"Wrong max advance: {eligibility['max_advance_amount']}, expected 40000")
                    return False
                
                if eligibility['monthly_salary'] != 80000:
                    self.log_result("Eligibility Check", False, f"Wrong salary: {eligibility['monthly_salary']}")
                    return False
                
                self.log_result("Eligibility Check", True, f"Eligible, Max advance: ₹{eligibility['max_advance_amount']}")
            return True
        else:
            self.log_result("Eligibility Check", False, f"Status {response.status_code}: {response.text}")
            return False
    
    def test_4_early_salary_requests(self):
        """Test early salary request creation with various amounts"""
        print("🧪 Testing Early Salary Requests...")
        
        test_cases = [
            # (amount, expected_fee, expected_disbursed, should_succeed)
            (20000, 499, 19501, True),
            (30000, 999, 29001, True), 
            (40000, 999, 39001, True),
            (500, None, None, False),    # Below minimum
            (50000, None, None, False),  # Above max allowed for this employee
            (150000, None, None, False), # Above absolute limit
        ]
        
        success_count = 0
        for amount, expected_fee, expected_disbursed, should_succeed in test_cases:
            
            request_data = {
                "employee_id": "emp_001",
                "advance_amount": amount
            }
            
            response = self.make_request('POST', '/early-salary/request', json=request_data)
            
            if response is None:
                self.log_result(f"Request ₹{amount}", False, "Connection failed")
                continue
            
            if should_succeed:
                if response.status_code == 200:
                    data = response.json()
                    
                    # Check platform fee
                    if data.get('platform_fee') != expected_fee:
                        self.log_result(f"Request ₹{amount}", False, f"Wrong fee: ₹{data.get('platform_fee')}, expected ₹{expected_fee}")
                        continue
                    
                    # Check disbursed amount
                    if data.get('disbursed_amount') != expected_disbursed:
                        self.log_result(f"Request ₹{amount}", False, f"Wrong disbursed: ₹{data.get('disbursed_amount')}, expected ₹{expected_disbursed}")
                        continue
                    
                    # Check status
                    if data.get('status') != 'approved':
                        self.log_result(f"Request ₹{amount}", False, f"Wrong status: {data.get('status')}")
                        continue
                    
                    self.log_result(f"Request ₹{amount}", True, f"Fee: ₹{data['platform_fee']}, Disbursed: ₹{data['disbursed_amount']}")
                    self.request_ids.append(data['id'])  # Store for transfer test
                    success_count += 1
                    
                    # Break after first successful request to avoid monthly limit
                    break
                elif response.status_code == 400 and "Already requested early salary this month" in response.text:
                    self.log_result(f"Request ₹{amount}", True, "Monthly limit reached (expected)")
                    success_count += 1
                    break
                else:
                    self.log_result(f"Request ₹{amount}", False, f"Status {response.status_code}: {response.text}")
            else:
                if response.status_code == 400:
                    self.log_result(f"Request ₹{amount}", True, f"Correctly rejected: {response.text}")
                    success_count += 1
                else:
                    self.log_result(f"Request ₹{amount}", False, f"Should have been rejected but got status {response.status_code}")
        
        return success_count > 0
    
    def test_5_transfer_initiation(self):
        """Test transfer initiation"""
        print("🧪 Testing Transfer Initiation...")
        
        if not self.request_ids:
            # Try to get existing requests first
            response = self.make_request('GET', '/early-salary/history/emp_001')
            if response and response.status_code == 200:
                history = response.json()
                if history and len(history) > 0:
                    self.request_ids = [req['id'] for req in history if req.get('transfer_status') == 'pending']
        
        if not self.request_ids:
            self.log_result("Transfer Initiation", False, "No pending requests available for transfer test")
            return False
        
        request_id = self.request_ids[0]
        response = self.make_request('POST', f'/early-salary/initiate-transfer/{request_id}')
        
        if response is None:
            self.log_result("Transfer Initiation", False, "Connection failed")
            return False
        
        if response.status_code == 200:
            data = response.json()
            if data.get('message') == 'Transfer initiated successfully':
                self.log_result("Transfer Initiation", True, f"Transfer initiated for request {request_id}")
                return True
            else:
                self.log_result("Transfer Initiation", False, f"Unexpected response: {data}")
                return False
        else:
            self.log_result("Transfer Initiation", False, f"Status {response.status_code}: {response.text}")
            return False
    
    def test_6_early_salary_history(self):
        """Test early salary history retrieval"""
        print("🧪 Testing Early Salary History...")
        
        response = self.make_request('GET', '/early-salary/history/emp_001')
        
        if response is None:
            self.log_result("Early Salary History", False, "Connection failed")
            return False
        
        if response.status_code == 200:
            history = response.json()
            
            if not isinstance(history, list):
                self.log_result("Early Salary History", False, "Response should be a list")
                return False
            
            # Check if we have any records
            if len(history) > 0:
                # Verify required fields in first record
                required_fields = ['id', 'employee_id', 'request_date', 'advance_amount', 'platform_fee', 'disbursed_amount', 'status', 'transfer_status']
                missing_fields = [field for field in required_fields if field not in history[0]]
                
                if missing_fields:
                    self.log_result("Early Salary History", False, f"Missing fields in history: {missing_fields}")
                    return False
                
                self.log_result("Early Salary History", True, f"Retrieved {len(history)} records with correct structure")
            else:
                self.log_result("Early Salary History", True, "No history records (expected for new employee)")
            return True
        else:
            self.log_result("Early Salary History", False, f"Status {response.status_code}: {response.text}")
            return False
    
    def test_7_voucher_endpoints(self):
        """Test voucher endpoints"""
        print("🧪 Testing Voucher Endpoints...")
        
        # Test get all vouchers
        response = self.make_request('GET', '/vouchers/emp_001')
        
        if response is None:
            self.log_result("Get Vouchers", False, "Connection failed")
            return False
        
        if response.status_code == 200:
            vouchers = response.json()
            
            if not isinstance(vouchers, list):
                self.log_result("Get Vouchers", False, "Response should be a list")
                return False
            
            if len(vouchers) != 3:
                self.log_result("Get Vouchers", False, f"Expected 3 vouchers, got {len(vouchers)}")
                return False
            
            # Check voucher names
            expected_names = ["Meals & Food", "Transport", "Fuel Allowance"]
            actual_names = [v['name'] for v in vouchers]
            
            for name in expected_names:
                if name not in actual_names:
                    self.log_result("Get Vouchers", False, f"Missing voucher: {name}")
                    return False
            
            self.log_result("Get Vouchers", True, f"Retrieved {len(vouchers)} vouchers: {', '.join(actual_names)}")
            
            # Test individual voucher retrieval
            response = self.make_request('GET', '/voucher/v1')
            
            if response is None:
                self.log_result("Get Individual Voucher", False, "Connection failed")
                return False
            
            if response.status_code == 200:
                voucher = response.json()
                
                if voucher.get('name') != 'Meals & Food':
                    self.log_result("Get Individual Voucher", False, f"Wrong voucher name: {voucher.get('name')}")
                    return False
                
                self.log_result("Get Individual Voucher", True, f"Retrieved voucher: {voucher['name']}, Balance: ₹{voucher['balance']}")
                return True
            else:
                self.log_result("Get Individual Voucher", False, f"Status {response.status_code}: {response.text}")
                return False
        else:
            self.log_result("Get Vouchers", False, f"Status {response.status_code}: {response.text}")
            return False
    
    def test_8_transaction_endpoints(self):
        """Test transaction endpoints"""
        print("🧪 Testing Transaction Endpoints...")
        
        # Test get all transactions
        response = self.make_request('GET', '/transactions/emp_001')
        
        if response is None:
            self.log_result("Get Transactions", False, "Connection failed")
            return False
        
        if response.status_code == 200:
            transactions = response.json()
            
            if not isinstance(transactions, list):
                self.log_result("Get Transactions", False, "Response should be a list")
                return False
            
            if len(transactions) == 0:
                self.log_result("Get Transactions", False, "No transactions found, demo data might not be initialized")
                return False
            
            # Verify transaction structure
            required_fields = ['id', 'employee_id', 'merchant', 'amount', 'date', 'type', 'icon']
            missing_fields = [field for field in required_fields if field not in transactions[0]]
            
            if missing_fields:
                self.log_result("Get Transactions", False, f"Missing fields in transactions: {missing_fields}")
                return False
            
            self.log_result("Get Transactions", True, f"Retrieved {len(transactions)} transactions")
            
            # Test filtering by category
            response = self.make_request('GET', '/transactions/emp_001?category=meals')
            
            if response is None:
                self.log_result("Filter Transactions", False, "Connection failed")
                return False
            
            if response.status_code == 200:
                filtered_transactions = response.json()
                
                # All should be meals type
                non_meals = [t for t in filtered_transactions if t.get('type') != 'meals']
                if non_meals:
                    self.log_result("Filter Transactions", False, f"Found non-meals transactions in filtered result")
                    return False
                
                self.log_result("Filter Transactions", True, f"Category filtering works: {len(filtered_transactions)} meals transactions")
                return True
            else:
                self.log_result("Filter Transactions", False, f"Status {response.status_code}: {response.text}")
                return False
        else:
            self.log_result("Get Transactions", False, f"Status {response.status_code}: {response.text}")
            return False
    
    def run_all_tests(self):
        """Run all backend tests"""
        print("🚀 Starting Comprehensive Backend API Tests")
        print(f"🔗 Backend URL: {BASE_URL}")
        print("=" * 60)
        
        tests = [
            self.test_1_demo_data_initialization,
            self.test_2_employee_endpoints,
            self.test_3_early_salary_eligibility,
            self.test_4_early_salary_requests,
            self.test_5_transfer_initiation,
            self.test_6_early_salary_history,
            self.test_7_voucher_endpoints,
            self.test_8_transaction_endpoints,
        ]
        
        passed = 0
        failed = 0
        
        for test in tests:
            try:
                if test():
                    passed += 1
                else:
                    failed += 1
            except Exception as e:
                print(f"❌ FAIL: {test.__name__} - Exception: {str(e)}")
                failed += 1
        
        print("=" * 60)
        print(f"📊 TEST SUMMARY")
        print(f"✅ Passed: {passed}")
        print(f"❌ Failed: {failed}")
        print(f"📈 Success Rate: {passed/(passed+failed)*100:.1f}%")
        
        return passed, failed

if __name__ == "__main__":
    tester = BackendTester()
    tester.run_all_tests()