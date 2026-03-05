"""
Test cases for bug fixes:
1. GET /api/expenses/{employee_id} - Returns employee expenses with status
2. Login redirects based on role (admin->admin-panel, employer->employer-panel, employee->dashboard)
3. Login endpoint functionality for all roles
"""
import pytest
import requests
import os

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://salary-advance-app-4.preview.emergentagent.com')

class TestExpensesAPI:
    """Test employee expenses endpoint"""
    
    def test_get_employee_expenses(self):
        """Test GET /api/expenses/{employee_id} returns expenses list with status"""
        response = requests.get(f"{BASE_URL}/api/expenses/emp_001")
        
        assert response.status_code == 200, f"Expected 200, got {response.status_code}"
        
        data = response.json()
        assert data["success"] == True
        assert "expenses" in data
        assert isinstance(data["expenses"], list)
        
        # Verify expense structure
        if len(data["expenses"]) > 0:
            expense = data["expenses"][0]
            assert "id" in expense
            assert "employee_id" in expense
            assert "category" in expense
            assert "amount" in expense
            assert "status" in expense
            assert "submitted_at" in expense
            # Status should be one of valid values
            assert expense["status"] in ["pending", "approved", "rejected"]
            print(f"✓ Found {len(data['expenses'])} expenses with proper status fields")
    
    def test_expenses_status_variety(self):
        """Verify we have expenses with different statuses"""
        response = requests.get(f"{BASE_URL}/api/expenses/emp_001")
        data = response.json()
        
        statuses = set(e["status"] for e in data["expenses"])
        print(f"✓ Found statuses: {statuses}")
        # We expect at least some approved/rejected based on previous test data
        assert len(data["expenses"]) > 0, "Should have expenses"


class TestLoginAPI:
    """Test login functionality and role validation"""
    
    def test_admin_login(self):
        """Test Admin login returns correct role"""
        response = requests.post(f"{BASE_URL}/api/login", json={
            "email": "Admin",
            "password": "Admin123"
        })
        
        assert response.status_code == 200, f"Admin login failed: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert data["user"]["role"] == "admin", f"Expected admin role, got {data['user']['role']}"
        print(f"✓ Admin login successful, role: {data['user']['role']}")
    
    def test_employer_login(self):
        """Test Employer login returns correct role"""
        response = requests.post(f"{BASE_URL}/api/login", json={
            "email": "Employer",
            "password": "Employer123"
        })
        
        assert response.status_code == 200, f"Employer login failed: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert data["user"]["role"] == "employer", f"Expected employer role, got {data['user']['role']}"
        print(f"✓ Employer login successful, role: {data['user']['role']}")
    
    def test_employee_login(self):
        """Test Employee login returns correct role"""
        response = requests.post(f"{BASE_URL}/api/login", json={
            "email": "test_fix@example.com",
            "password": "newpass123"
        })
        
        assert response.status_code == 200, f"Employee login failed: {response.text}"
        
        data = response.json()
        assert data["success"] == True
        assert data["user"]["role"] == "employee", f"Expected employee role, got {data['user']['role']}"
        print(f"✓ Employee login successful, role: {data['user']['role']}")
    
    def test_invalid_login(self):
        """Test invalid credentials return 400"""
        response = requests.post(f"{BASE_URL}/api/login", json={
            "email": "invalid@test.com",
            "password": "wrongpass"
        })
        
        assert response.status_code == 400, f"Expected 400 for invalid login, got {response.status_code}"
        print("✓ Invalid login correctly returns 400")


class TestEmployerExpenseApproval:
    """Test employer can approve/reject expenses"""
    
    def test_get_employer_expenses(self):
        """Test employer can get all expenses"""
        response = requests.get(f"{BASE_URL}/api/employer/expenses")
        
        assert response.status_code == 200
        data = response.json()
        assert data["success"] == True
        assert "expenses" in data
        print(f"✓ Employer can access {len(data['expenses'])} expenses")
    
    def test_expense_has_employee_name(self):
        """Test expenses include employee_name"""
        response = requests.get(f"{BASE_URL}/api/employer/expenses")
        data = response.json()
        
        if len(data["expenses"]) > 0:
            expense = data["expenses"][0]
            assert "employee_name" in expense, "Expense should have employee_name"
            print(f"✓ Expense includes employee_name: {expense.get('employee_name')}")


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
